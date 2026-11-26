const test = require("node:test");
const assert = require("node:assert");
const { invoice, checkInvoice, CARD_MAX } = require("../config");

const base = { currency: "USD", subtotal: 7995000, insurance: 5000, total: 8000000, paymentMethod: "bank_transfer", bankAccounts: [{}] };
const card = (cardAmount) => ({ ...base, paymentMethod: "card", cardAmount });

test("default config is card and valid", () => {
  assert.strictEqual(invoice.paymentMethod, "card");
  assert.strictEqual(checkInvoice(invoice).amountMinor, invoice.cardAmount * 100); // deposit in cents
});

test("bank_transfer invoice charges nothing by card", () => {
  assert.strictEqual(checkInvoice(base).amountMinor, null);
});

test("checkInvoice fails when total does not match", () => {
  assert.throws(() => checkInvoice({ ...base, total: 8000001 }), /does not equal/);
});

test("checkInvoice handles decimal amounts", () => {
  assert.doesNotThrow(() => checkInvoice({ ...base, subtotal: 0.1, insurance: 0.2, total: 0.3 }));
  assert.throws(() => checkInvoice({ ...base, total: 10.001, subtotal: 10.001, insurance: 0 }), /Invalid/);
});

test("checkInvoice rejects unsupported currency and payment method", () => {
  assert.throws(() => checkInvoice({ ...base, currency: "GBP" }), /Unsupported currency/);
  assert.throws(() => checkInvoice({ ...base, paymentMethod: "cash" }), /paymentMethod/);
});

test("card mode: cardAmount missing, above total or above CARD_MAX is refused", () => {
  assert.throws(() => checkInvoice(card(null)), /needs cardAmount/);
  assert.throws(() => checkInvoice(card(undefined)), /needs cardAmount/);
  assert.throws(() => checkInvoice(card(9000000)), /must not exceed/); // above the total
  assert.throws(() => checkInvoice(card(8000000)), /at most/); // equals total but above CARD_MAX
  assert.throws(() => checkInvoice(card(CARD_MAX + 0.01)), /at most/);
  assert.throws(() => checkInvoice(card(0)), /positive/);
  assert.throws(() => checkInvoice(card("20000")), /Invalid cardAmount/);
});

test("card mode: paying the full total by card is allowed within CARD_MAX", () => {
  const inv = checkInvoice({ ...base, subtotal: 90000, insurance: 0, total: 90000, paymentMethod: "card", cardAmount: 90000 });
  assert.strictEqual(inv.amountMinor, 9000000);
});

test("card mode: a deposit up to CARD_MAX is accepted and charged in cents", () => {
  assert.strictEqual(CARD_MAX, 999999.99); // Stripe's per-transaction ceiling
  assert.strictEqual(checkInvoice(card(900000)).amountMinor, 90000000);
  assert.strictEqual(checkInvoice(card(CARD_MAX)).amountMinor, 99999999);
});
