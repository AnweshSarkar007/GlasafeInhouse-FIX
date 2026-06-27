function clean(value) {
  return value === undefined || value === null ? "" : String(value).trim();
}

function moneyAmount(priceSet) {
  const amount = priceSet?.shopMoney?.amount ?? priceSet?.presentmentMoney?.amount;
  if (amount === undefined || amount === null || amount === "") return null;
  const parsed = Number(amount);
  return Number.isFinite(parsed) ? parsed : null;
}

function getOriginalPaymentMethod(order) {
  const tags = order?.tags || [];
  const gateways = order?.paymentGatewayNames || [];
  const shippingAmount = moneyAmount(order?.totalShippingPriceSet);

  const tokens = [...tags, ...gateways]
    .map(x => clean(x).toLowerCase())
    .filter(Boolean);

  const isPartiallyPaid = tokens.some(t =>
    t.includes("ppcod-upi") ||
    t.includes("gokwik ppcod") ||
    t.includes("partially paid") ||
    t.includes("partially_paid")
  );
  if (isPartiallyPaid) return "PARTIALLY PAID";

  const isC2P = tokens.some(t => t.includes("c2p") || t.includes("converted to prepaid"));
  if (isC2P) return "PREPAID";

  const isCOD = tokens.some(t =>
    t === "cod" ||
    t === "cash_on_delivery" ||
    t.includes("cash on delivery") ||
    t.startsWith("cod_") ||
    t === "cod_confirmed" ||
    t === "cod_cancelled" ||
    t.includes("converted to prepaid - codfirm") ||
    t.includes("confirmed-codfirm") ||
    t.includes("unconfirmed-codfirm") ||
    t.includes("cancelled-codfirm")
  );
  if (isCOD) return "COD";

  const isPrepaid = tokens.some(t =>
    t === "prepaid" ||
    t.includes("razorpay") ||
    t === "upi" ||
    t === "gokwik upi" ||
    t === "cards" ||
    t === "gokwik cards" ||
    t === "wallets" ||
    t === "gokwik wallets" ||
    t === "netbanking" ||
    t === "gokwik netbanking" ||
    t === "emi" ||
    t === "gokwik emi" ||
    t === "bnpl" ||
    t === "gokwik bnpl" ||
    t.includes("bnpl-lazypay") ||
    t.includes("shopify_store_credit") ||
    t.includes("converted from cod")
  );
  if (isPrepaid) return "PREPAID";

  if (shippingAmount === null) return "UNKNOWN";
  if (shippingAmount > 0) return "COD";

  return "PREPAID";
}

module.exports = {
  getOriginalPaymentMethod
};
