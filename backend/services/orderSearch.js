function cleanOrderId(value) {
  return String(value || "").trim().replace(/^#/, "");
}

// Multiple numeric values are deliberately treated as order IDs only. This
// keeps ordinary searches such as "Ravi Kumar" and phone/AWB searches intact.
function parseMultiOrderIds(value) {
  const text = String(value || "").trim();
  if (!text) return [];

  const values = text.split(/[\s,]+/).filter(Boolean);
  if (values.length < 2 || !values.every(item => /^#?\d+$/.test(item))) {
    return [];
  }

  return [...new Set(values.map(cleanOrderId))];
}

function matchesMultiOrderId(row, orderIds) {
  if (!orderIds.length) return false;
  return orderIds.includes(cleanOrderId(row?.order_id_clean || row?.order_id));
}

module.exports = {
  cleanOrderId,
  matchesMultiOrderId,
  parseMultiOrderIds
};
