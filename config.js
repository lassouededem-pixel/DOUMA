// Invoice shown on the payment page. No secrets here.
// To change the amount, edit subtotal, insurance and total below.
const invoice = {
  invoiceNumber: "FC26963", // TODO confirm: the PDF filename says FC26964
  invoiceDate: "2026-11-26",
  seller: "QVS ONE MEMBER COMPANY LTD",
  product:
    "Extra Virgin Olive Oil, Tunisian origin, fresh harvest. 9 flexi-tanks, 238,500 KG, CIF Hai Phong port",
  subtotal: 90000,
  insurance: 0,
  total: 90000,
  currency: "USD", // Stripe supports USD, EUR, etc.

  // "card": the page shows a Stripe checkout (contact + billing + card fields) for a deposit.
  // "bank_transfer": the page shows only the bank details below, no card payment.
  paymentMethod: "card",
  cardAmount: 90000, // Charged by card via Stripe. Must be > 0, <= total, and <= CARD_MAX.

  // Bank details, as printed on the invoice.
  bankAccounts: [
    {
      title: "Transfer from",
      bank: "BIDV Bank",
      accountNumber: "8836527622",
      swift: "BIDVVNVX",
      accountName: "VO DUY HOANG",
    },
    
  ],
};

// Highest card payment allowed, in the invoice currency. Stripe's hard per-transaction
// ceiling is 999,999.99 (99,999,999 in minor units); card networks and the buyer's bank
// cap real charges far lower, so a live card will rarely authorise anything this large.
const CARD_MAX = 999999.99;

// Smallest currency unit per currency (Stripe amounts are integers in these units).
const MINOR_UNITS = { TND: 1000, EUR: 100, USD: 100 };

// Throws if the invoice is inconsistent. The server calls this at startup and refuses to start on error.
function checkInvoice(inv) {
  const unit = MINOR_UNITS[inv.currency];
  if (!unit) throw new Error(`Unsupported currency: ${inv.currency}`);
  const minor = (n) => Math.round(n * unit);
  const checkAmount = (key) => {
    const n = inv[key];
    if (typeof n !== "number" || !(n >= 0) || Math.abs(n * unit - minor(n)) > 1e-6) {
      throw new Error(`Invalid ${key}: ${n}`);
    }
  };
  ["subtotal", "insurance", "total"].forEach(checkAmount);
  if (minor(inv.subtotal) + minor(inv.insurance) !== minor(inv.total)) {
    throw new Error(
      `Invoice total ${inv.total} does not equal subtotal ${inv.subtotal} + insurance ${inv.insurance}`
    );
  }
  if (minor(inv.total) <= 0) throw new Error("Invoice total must be positive");

  if (inv.paymentMethod === "bank_transfer") {
    if (!inv.bankAccounts || inv.bankAccounts.length === 0) throw new Error("bank_transfer needs bankAccounts");
    return { ...inv, amountMinor: null };
  }
  if (inv.paymentMethod !== "card") throw new Error("paymentMethod must be bank_transfer or card");

  // Card mode: only a deposit, never the full total.
  if (inv.cardAmount === null || inv.cardAmount === undefined) throw new Error("card mode needs cardAmount");
  checkAmount("cardAmount");
  if (minor(inv.cardAmount) <= 0) throw new Error("cardAmount must be positive");
  if (minor(inv.cardAmount) > minor(inv.total)) throw new Error("cardAmount must not exceed the invoice total");
  if (inv.cardAmount > CARD_MAX) throw new Error(`cardAmount must be at most ${CARD_MAX} ${inv.currency}`);
  return { ...inv, amountMinor: minor(inv.cardAmount) };
}

module.exports = { invoice, checkInvoice, CARD_MAX, MINOR_UNITS };
