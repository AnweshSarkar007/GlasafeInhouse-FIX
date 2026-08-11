function cleanOrderId(value) {
  return String(value || "").trim().replace(/^#/, "");
}

// Multiple numeric values are grouped into exact-match order-ID and AWB buckets.
// Normal text and single-token searches retain their usual substring behavior.
function classifyMultiSearchTokens(value) {
  const text = String(value || "").trim();
  if (!text) return null;

  const values = text.split(/[\s,]+/).filter(Boolean);
  if (values.length < 2 || !values.every(item => /^#?\d+$/.test(item))) {
    return null;
  }

  const orderIds = [];
  const awbs = [];
  for (const value of values.map(cleanOrderId)) {
    const bucket = value.length <= 6 ? orderIds : awbs;
    if (!bucket.includes(value)) bucket.push(value);
  }

  return { orderIds, awbs };
}

function matchesMultiSearchTokens(row, { orderIds = [], awbs = [] } = {}) {
  return (
    orderIds.includes(cleanOrderId(row?.order_id_clean || row?.order_id)) ||
    awbs.includes(String(row?.awb || "").trim())
  );
}

module.exports = {
  classifyMultiSearchTokens,
  cleanOrderId,
  matchesMultiSearchTokens
};
