const { MINOR_UNITS } = require("./config");

// All page text lives in TEXT. Edit it here to change the wording.
const TEXT = {
  invoiceHeading: "Invoice",
  date: "Invoice date",
  subtotal: "Subtotal",
  insurance: "Insurance",
  total: "Total to pay",
  amountToPay: "Amount to pay",
  // bank_transfer mode
  bankHeading: "Pay by bank transfer",
  bankIntro: "Please transfer the total amount to the beneficiary account, with the invoice number as payment reference.",
  reference: "Payment reference",
  bank: "Bank",
  accountNumber: "Account number",
  iban: "IBAN",
  swift: "SWIFT code",
  accountName: "Account name",
  copyAccountNumber: "Copy account number",
  copyIban: "Copy IBAN",
  copySwift: "Copy SWIFT",
  copyReference: "Copy reference",
  copied: "Copied",
  copyFailed: "Copy failed",
  // card mode — contact and billing form
  contact: "Contact",
  email: "Email",
  billing: "Billing address",
  country: "Country / region",
  firstName: "First name",
  lastName: "Last name",
  company: "Company",
  address: "Address",
  address2: "Apartment, suite, etc.",
  city: "City",
  postalCode: "Postal code",
  phone: "Phone",
  optional: " (optional)",
  cardIntro: "A deposit of {deposit} is payable by card now. The balance of {balance} is payable by bank transfer.",
  payment: "Payment",
  deposit: "Deposit to pay now",
  payButton: "Pay",
  payNoteStripe: "Payments are processed securely by Stripe. Your card details never reach this site.",
  mockNote: "Stripe test keys are not set, so the card step is simulated. No real payment is made.",
  simulateSuccess: "Simulate successful payment",
  simulateFailure: "Simulate failed payment",
  cardLoading: "Loading secure card field…",
  // result pages
  thanksTitle: "Thank you",
  thanksBody:
    "We are now confirming your payment with our payment provider. The seller will send you a confirmation once it is complete.",
  failTitle: "Payment not completed",
  failBody: "Your payment was not completed. You can try again, or contact the seller if you believe this is an error.",
  retry: "Back to the invoice",
  errorTitle: "Something went wrong",
  errorBody: "The payment could not be started. Please try again in a few minutes.",
  notFoundTitle: "Page not found",
};

// A short country list for the billing form.
const COUNTRIES = [
  "Algeria", "Australia", "Austria", "Bahrain", "Belgium", "Brazil", "Canada", "China", "Denmark", "Egypt",
  "Finland", "France", "Germany", "Greece", "India", "Indonesia", "Ireland", "Italy", "Japan", "Jordan",
  "Kuwait", "Lebanon", "Libya", "Malaysia", "Morocco", "Netherlands", "Norway", "Oman", "Philippines", "Poland",
  "Portugal", "Qatar", "Saudi Arabia", "Singapore", "South Korea", "Spain", "Sweden", "Switzerland", "Thailand",
  "Tunisia", "Turkey", "United Arab Emirates", "United Kingdom", "United States", "Vietnam",
];

const escape = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function layout(title, body, head = "") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)}</title>
<link rel="stylesheet" href="/style.css">
${head}
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

// "USD 8,000,000.00"
function money(amount, currency) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "code" }).format(amount);
}

function longDate(iso) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));
}

const amountRow = (label, value, cls = "") =>
  `<div class="row ${cls}"><span>${escape(label)}</span><span>${escape(value)}</span></div>`;

const copyRow = (label, shown, value, buttonLabel) => `<div class="bank-row">
<dt>${escape(label)}</dt>
<dd><span${value ? ' class="mono"' : ""}>${escape(shown)}</span>${
  value
    ? ` <button type="button" class="copy" hidden data-copy="${escape(value)}" data-done="${escape(TEXT.copied)}" data-fail="${escape(TEXT.copyFailed)}">${escape(buttonLabel)}</button>`
    : ""
}</dd>
</div>`;

function textField(name, label, { type = "text", required = false, optional = false, autocomplete } = {}) {
  const placeholder = label + (optional ? TEXT.optional : "");
  return `<label class="field">
<input type="${type}" name="${escape(name)}"${required ? " required" : ""}${
    autocomplete ? ` autocomplete="${autocomplete}"` : ""
  } placeholder="${escape(placeholder)}" aria-label="${escape(placeholder)}">
</label>`;
}

function summaryCard(inv) {
  const [productTitle, ...productRest] = inv.product.split(". ");
  const unit = MINOR_UNITS[inv.currency];
  // Card mode shows only the amount actually charged. Bank mode shows the full breakdown.
  const rows =
    inv.paymentMethod === "card"
      ? amountRow(TEXT.amountToPay, money(inv.amountMinor / unit, inv.currency), "label")
      : `${amountRow(TEXT.subtotal, money(inv.subtotal, inv.currency), "sub")}
${amountRow(TEXT.insurance, money(inv.insurance, inv.currency), "sub")}
${amountRow(TEXT.total, money(inv.total, inv.currency), "label")}`;
  return `<div class="summary-card">
<p class="label">${escape(productTitle)}</p>
${productRest.length ? `<p class="sub">${escape(productRest.join(". "))}</p>` : ""}
<div class="amounts">
${rows}
</div>
</div>`;
}

function bankSection(inv) {
  const accounts = inv.bankAccounts
    .map(
      (a) => `<section class="bank">
<h3>${escape(a.title)}</h3>
<dl>
${copyRow(TEXT.bank, a.bank)}
${a.iban ? copyRow(TEXT.iban, a.iban.replace(/(.{4})(?=.)/g, "$1 "), a.iban, TEXT.copyIban) : ""}
${a.accountNumber ? copyRow(TEXT.accountNumber, a.accountNumber, a.accountNumber, TEXT.copyAccountNumber) : ""}
${a.swift ? copyRow(TEXT.swift, a.swift, a.swift, TEXT.copySwift) : ""}
${copyRow(TEXT.accountName, a.accountName)}
</dl>
</section>`
    )
    .join("\n");
  return `<h2 class="section-title">${escape(TEXT.bankHeading)}</h2>
<p class="note">${escape(TEXT.bankIntro)}</p>
<section class="bank">
<dl>
${copyRow(TEXT.reference, inv.invoiceNumber, inv.invoiceNumber, TEXT.copyReference)}
</dl>
</section>
${accounts}
<div class="total-row"><span>${escape(TEXT.total)}</span><strong>${escape(money(inv.total, inv.currency))}</strong></div>
<p class="sr-only" id="copy-status" aria-live="polite"></p>`;
}

// The contact + billing fields, shared by the Stripe and mock card forms.
function buyerFields() {
  const countryOptions = [`<option value="">${escape(TEXT.country)}</option>`]
    .concat(COUNTRIES.map((c) => `<option>${escape(c)}</option>`))
    .join("");
  return `<h2 class="section-title">${escape(TEXT.contact)}</h2>
${textField("email", TEXT.email, { type: "email", required: true, autocomplete: "email" })}

<h2 class="section-title">${escape(TEXT.billing)}</h2>
<label class="field">
<select name="country" required autocomplete="country-name" aria-label="${escape(TEXT.country)}">${countryOptions}</select>
</label>
<div class="row-2">
${textField("firstName", TEXT.firstName, { required: true, autocomplete: "given-name" })}
${textField("lastName", TEXT.lastName, { required: true, autocomplete: "family-name" })}
</div>
${textField("company", TEXT.company, { optional: true, autocomplete: "organization" })}
${textField("address", TEXT.address, { required: true, autocomplete: "address-line1" })}
${textField("address2", TEXT.address2, { optional: true, autocomplete: "address-line2" })}
<div class="row-2">
${textField("city", TEXT.city, { required: true, autocomplete: "address-level2" })}
${textField("postalCode", TEXT.postalCode, { optional: true, autocomplete: "postal-code" })}
</div>
${textField("phone", TEXT.phone, { type: "tel", optional: true, autocomplete: "tel" })}`;
}

// Card mode. The card number / expiry / CVC are entered in Stripe's own iframe (Payment
// Element); they never touch this page. In mock mode (no keys) the card step is simulated.
function cardSection(inv, { mock, publishableKey } = {}) {
  const unit = MINOR_UNITS[inv.currency];
  const amount = money(inv.amountMinor / unit, inv.currency);

  if (mock) {
    return `<form method="post" action="/mock-confirm">
${buyerFields()}
<h2 class="section-title">${escape(TEXT.payment)}</h2>
<p class="note">${escape(TEXT.mockNote)}</p>
<button type="submit" name="result" value="success" class="pay-button">${escape(TEXT.simulateSuccess)}</button>
<button type="submit" name="result" value="failure" class="pay-button secondary">${escape(TEXT.simulateFailure)}</button>
</form>`;
  }

  return `<form id="checkout-form">
${buyerFields()}
<h2 class="section-title">${escape(TEXT.payment)}</h2>
<div id="payment-element"><p class="note" id="card-loading">${escape(TEXT.cardLoading)}</p></div>
<p class="field-error" id="card-error" role="alert"></p>
<button type="submit" id="pay-btn" class="pay-button">${escape(TEXT.payButton)} ${escape(amount)}</button>
<p class="note center">${escape(TEXT.payNoteStripe)}</p>
</form>`;
}

function cardHead(publishableKey) {
  return `<script src="https://js.stripe.com/v3/"></script>
<script src="/checkout.js" data-pk="${escape(publishableKey)}" defer></script>`;
}

function invoicePage(inv, opts) {
  const card = inv.paymentMethod === "card";
  const head = card ? (opts && !opts.mock ? cardHead(opts.publishableKey) : "") : `<script src="/copy.js" defer></script>`;
  return layout(
    `${TEXT.invoiceHeading} ${inv.invoiceNumber}`,
    `<p class="brand">${escape(inv.seller)}</p>
<h1>${escape(TEXT.invoiceHeading)} ${escape(inv.invoiceNumber)}</h1>
<p class="note">${escape(TEXT.date)}: ${escape(longDate(inv.invoiceDate))}</p>
${summaryCard(inv)}
${card ? cardSection(inv, opts || {}) : bankSection(inv)}`,
    head
  );
}

function messagePage(title, body, withRetry) {
  return layout(
    title,
    `<h1>${escape(title)}</h1>
${body ? `<p>${escape(body)}</p>` : ""}
${withRetry ? `<p><a class="link" href="/">${escape(TEXT.retry)}</a></p>` : ""}`
  );
}

module.exports = { TEXT, invoicePage, messagePage };
