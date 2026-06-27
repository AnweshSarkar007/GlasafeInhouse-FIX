function normalizeStatusValue(value) {
  return String(value || "").trim().toUpperCase().replaceAll("_", " ");
}

function isDeliveredStatus(value) {
  const status = normalizeStatusValue(value);
  if (!status || status.includes("UNDELIVERED")) return false;
  return ["DELIVERED", "RETURN DELIVERED", "RTO DELIVERED"].includes(status);
}

function hasDeliveredSignal(row) {
  const deliveredDate = String(row?.delivered_date || "").trim();
  return deliveredDate !== "" || isDeliveredStatus(row?.current_status);
}

function isWorkspaceQueueMatch(row, type) {
  const normalizedType = String(type || "").trim().toUpperCase();
  const status = normalizeStatusValue(row?.current_status);

  if (normalizedType === "NDR") {
    return status.includes("NDR") && !hasDeliveredSignal(row);
  }

  if (normalizedType === "OFD") {
    return ["OUT FOR DELIVERY", "OFD"].includes(status) && !hasDeliveredSignal(row);
  }

  if (normalizedType === "RTO") {
    return (
      (status.includes("RTO") || status.includes("RETURNING") || status.includes("RETURNED")) &&
      !hasDeliveredSignal(row)
    );
  }

  return false;
}

module.exports = {
  hasDeliveredSignal,
  isDeliveredStatus,
  isWorkspaceQueueMatch,
  normalizeStatusValue
};
