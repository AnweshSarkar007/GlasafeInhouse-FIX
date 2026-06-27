const test = require("node:test");
const assert = require("node:assert/strict");

const { getOriginalPaymentMethod } = require("../services/paymentMethod");

test("payment method helper detects partially paid orders first", () => {
  const method = getOriginalPaymentMethod({
    tags: ["ppcod-upi"],
    paymentGatewayNames: ["Razorpay"],
    totalShippingPriceSet: { shopMoney: { amount: "0" } }
  });

  assert.equal(method, "PARTIALLY PAID");
});

test("payment method helper preserves COD and prepaid fallbacks", () => {
  assert.equal(getOriginalPaymentMethod({
    tags: ["cash on delivery"],
    paymentGatewayNames: [],
    totalShippingPriceSet: { shopMoney: { amount: "50" } }
  }), "COD");

  assert.equal(getOriginalPaymentMethod({
    tags: [],
    paymentGatewayNames: ["Razorpay"],
    totalShippingPriceSet: { shopMoney: { amount: "0" } }
  }), "PREPAID");
});
