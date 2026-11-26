// Stripe Elements checkout. The card number, expiry and CVC live inside Stripe's iframe,
// so they never reach our server. We only send the amount server-side (via /pay) and the
// buyer's billing details (via /order and to Stripe as billing_details).
(function () {
  var script = document.querySelector("script[data-pk]");
  var form = document.getElementById("checkout-form");
  var button = document.getElementById("pay-btn");
  var errorBox = document.getElementById("card-error");
  if (!script || !form || !button || !window.Stripe) return;

  var stripe = Stripe(script.dataset.pk);
  var elements, clientSecret, orderId;

  function fail(msg) {
    errorBox.textContent = msg;
    button.disabled = false;
  }

  // Create the PaymentIntent (amount is decided by the server) and mount the card field.
  fetch("/pay", { method: "POST" })
    .then(function (r) {
      if (!r.ok) throw new Error();
      return r.json();
    })
    .then(function (data) {
      clientSecret = data.clientSecret;
      orderId = data.orderId;
      elements = stripe.elements({ clientSecret: clientSecret });
      var loading = document.getElementById("card-loading");
      if (loading) loading.remove();
      elements.create("payment", { layout: "tabs" }).mount("#payment-element");
    })
    .catch(function () {
      var el = document.getElementById("payment-element");
      if (el) el.textContent = "Could not load the payment form. Please refresh the page.";
      button.disabled = true;
    });

  function field(name) {
    var el = form.elements[name];
    return el ? el.value.trim() : "";
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!clientSecret) return;
    errorBox.textContent = "";
    button.disabled = true;

    var name = (field("firstName") + " " + field("lastName")).trim();
    stripe
      .confirmPayment({
        elements: elements,
        clientSecret: clientSecret,
        confirmParams: {
          return_url: window.location.origin + "/merci",
          payment_method_data: {
            billing_details: { name: name, email: field("email"), phone: field("phone") },
          },
        },
        redirect: "if_required",
      })
      .then(function (result) {
        if (result.error) {
          fail(result.error.message || "Payment failed. Please check your card details.");
          return;
        }
        // Card accepted (confirmation is finalised by the webhook). Save the billing details, then move on.
        var body = new URLSearchParams();
        body.set("orderId", orderId);
        ["email", "firstName", "lastName", "company", "country", "address", "address2", "city", "postalCode", "phone"].forEach(
          function (n) {
            body.set(n, field(n));
          }
        );
        fetch("/order", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body })
          .catch(function () {})
          .then(function () {
            window.location.href = "/merci";
          });
      })
      .catch(function () {
        fail("Payment failed. Please try again.");
      });
  });
})();
