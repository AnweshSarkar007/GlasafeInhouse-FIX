function clean(value) {
  return value === undefined || value === null ? "" : String(value).trim();
}

function normalizeStatus(status) {
  return clean(status).toUpperCase();
}

const DELHIVERY_RTO_STATUSES = new Set([
  "LOST",
  "RETURNED_TO_ORIGIN"
]);

const DELHIVERY_RTO_IN_TRANSIT_STATUSES = new Set([
  "RETURNING_TO_ORIGIN"
]);

const SHIPROCKET_RTO_STATUSES = new Set([
  "RTO DELIVERED",
  "RTO_DELIVERED",
  "RETURN DELIVERED",
  "REACHED BACK AT_SELLER_CITY",
  "REACHED BACK AT SELLER CITY",
  "LOST",
  "DESTROYED"
]);

const SHIPROCKET_RTO_IN_TRANSIT_STATUSES = new Set([
  "RTO INITIATED",
  "RTO IN TRANSIT",
  "RTO OFD",
  "RTO_ACKNOWLEDGED",
  "RTO ACKNOWLEDGED",
  "RTO NDR",
  "RETURN PENDING"
]);

const SHADOWFAX_STATUS_MAP = new Map([
  ["NEW", "READY_FOR_PICKUP"],
  ["OUT FOR PICKUP", "READY_FOR_PICKUP"],
  ["IN MANIFEST", "IN TRANSIT"],
  ["IN TRANSIT", "IN TRANSIT"],
  ["PICKED AND IN-TRANSIT", "IN TRANSIT"],
  ["AT HUB", "IN TRANSIT"],
  ["RECEIVED AT HUB", "IN TRANSIT"],
  ["AT DESTINATION HUB", "IN TRANSIT"],
  ["YET TO BE ATTEMPTED", "IN TRANSIT"],
  ["YET TO BE ATTMEPTED", "IN TRANSIT"],
  ["OUT FOR DELIVERY", "OUT_FOR_DELIVERY"],
  ["OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY"],
  ["NDR", "NDR"],
  ["DELIVERED", "DELIVERED"],
  ["ALL", "OTHER"],
  ["ALL ORDERS", "OTHER"],
  ["PENDING PICKUP", "READY_FOR_PICKUP"],
  ["CANCELLED", "CANCELLED"],
  ["CANCELED", "CANCELLED"],
  ["RTO", "RTO"],
  ["RTO INITIATED", "RTO In Transit"],
  ["RTO IN TRANSIT", "RTO In Transit"],
  ["RETURNING TO ORIGIN", "RTO In Transit"],
  ["RETURNED TO ORIGIN", "RTO"]
]);

function isDelhiveryTerminalStatus(currentStatus) {
  const status = normalizeStatus(currentStatus);
  return [
    "DELIVERED",
    "LOST",
    "RETURNING_TO_ORIGIN",
    "RETURNED_TO_ORIGIN",
    "CANCELLED"
  ].includes(status);
}

function getDelhiveryFinalStatus(currentStatus) {
  const status = normalizeStatus(currentStatus);

  if (DELHIVERY_RTO_STATUSES.has(status)) return "RTO";
  if (DELHIVERY_RTO_IN_TRANSIT_STATUSES.has(status)) return "RTO In Transit";
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "DELIVERED") return "DELIVERED";
  if (status === "OUT_FOR_DELIVERY") return "OUT FOR DELIVERY";
  if (status === "READY_FOR_PICKUP") return "READY_FOR_PICKUP";
  if (status === "READY_TO_SHIP") return "READY_TO_SHIP";
  if (status === "SHIPPED") return "In Transit";

  return clean(currentStatus);
}

function getShiprocketFinalStatus(status) {
  const normalized = normalizeStatus(status);

  const ndrMatch = normalized.match(/^UNDELIVERED-(\d+)(?:ST|ND|RD|TH)? ATTEMPT$/);
  if (ndrMatch) return `NDR - ${ndrMatch[1]}`;

  if (normalized === "DELIVERED") return "DELIVERED";
  if (SHIPROCKET_RTO_STATUSES.has(normalized)) return "RTO";
  if (SHIPROCKET_RTO_IN_TRANSIT_STATUSES.has(normalized)) return "RTO In Transit";

  if (["CANCELED", "CANCELLED", "RETURN CANCELLED"].includes(normalized)) {
    return "CANCELLED";
  }

  if (normalized === "OUT FOR DELIVERY") return "OUT_FOR_DELIVERY";

  if ([
    "SHIPPED",
    "IN TRANSIT",
    "IN TRANSIT-AT DESTINATION HUB",
    "REACHED DESTINATION HUB"
  ].includes(normalized)) {
    return "IN TRANSIT";
  }

  if (["NEW ORDER", "INVOICED", "PICKUP SCHEDULED"].includes(normalized)) {
    return "READY_FOR_PICKUP";
  }

  if (["PICKUP ERROR", "PICKUP EXCEPTION"].includes(normalized)) return normalized;
  if (normalized === "UNTRACEABLE") return "NDR";

  return clean(status);
}

function getShadowfaxFinalStatus({ status, orderStatus, subcategory, category, deliveryDate, rtoDate, cancelledDate } = {}) {
  if (clean(rtoDate)) return "RTO";
  if (clean(deliveryDate)) return "DELIVERED";
  if (clean(cancelledDate)) return "CANCELLED";

  for (const candidate of [status, orderStatus, subcategory, category]) {
    const normalized = normalizeStatus(candidate).replace(/\s+/g, " ");
    if (SHADOWFAX_STATUS_MAP.has(normalized)) return SHADOWFAX_STATUS_MAP.get(normalized);
  }

  return "OTHER";
}

function getUnmappedShadowfaxStatus({ status, orderStatus, subcategory, category, deliveryDate, rtoDate, cancelledDate } = {}) {
  const values = [status, orderStatus, subcategory, category].map(value => normalizeStatus(value).replace(/\s+/g, " ")).filter(Boolean);
  return values.some(value => !SHADOWFAX_STATUS_MAP.has(value));
}

module.exports = {
  DELHIVERY_RTO_IN_TRANSIT_STATUSES,
  DELHIVERY_RTO_STATUSES,
  SHIPROCKET_RTO_IN_TRANSIT_STATUSES,
  SHIPROCKET_RTO_STATUSES,
  getDelhiveryFinalStatus,
  getShadowfaxFinalStatus,
  getShiprocketFinalStatus,
  getUnmappedShadowfaxStatus,
  isDelhiveryTerminalStatus,
  normalizeStatus
};
