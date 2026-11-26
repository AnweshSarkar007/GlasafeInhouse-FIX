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
  ["ORDER CREATED", "READY_FOR_PICKUP"],
  ["OUT FOR PICKUP", "READY_FOR_PICKUP"],
  ["PICKUP ON HOLD", "READY_FOR_PICKUP"],
  ["SELLER INITIATED DELAY", "READY_FOR_PICKUP"],
  ["ATTEMPTED BUT NOT PICKED", "READY_FOR_PICKUP"],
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
  ["OFD", "OUT_FOR_DELIVERY"],
  ["ASSIGNED FOR DELIVERY", "OUT_FOR_DELIVERY"],
  ["ASSIGNED", "IN TRANSIT"],
  ["NOT ATTEMPTED", "IN TRANSIT"],
  ["DELIVERY NOT ATTEMPTED", "IN TRANSIT"],
  ["CUSTOMER NOT CONTACTABLE", "NDR"],
  ["CUSTOMER INITIATED DELAY", "NDR"],
  ["CID", "NDR"],
  ["PINCODE UPDATED", "IN TRANSIT"],
  ["ATTEMPTED BUT NOT DELIVERED", "IN TRANSIT"],
  ["NDR", "NDR"],
  ["DELIVERED", "DELIVERED"],
  ["PENDING PICKUP", "READY_FOR_PICKUP"],
  ["CANCELLED", "CANCELLED"],
  ["CANCELED", "CANCELLED"],
  ["RTO", "RTO"],
  ["RTS DELIVERED", "RTO"],
  ["RETURNED TO SELLER", "RTO"],
  ["RETURN DELIVERED", "RTO"],
  ["RTO DELIVERED", "RTO"],
  ["RTO INITIATED", "RTO In Transit"],
  ["RTO IN TRANSIT", "RTO In Transit"],
  ["IN RTO/RTS PROCESS", "RTO In Transit"],
  ["IN TRANSIT RETURN", "RTO In Transit"],
  ["RETURN - IN TRANSIT", "RTO In Transit"],
  ["RETURN INITIATED", "RTO In Transit"],
  ["RTS", "RTO In Transit"],
  ["TO BE RTO SOON", "RTO In Transit"],
  ["ORDERS IN RETURN JOURNEY", "RTO In Transit"],
  ["RETURNING TO ORIGIN", "RTO In Transit"],
  ["RETURNED TO ORIGIN", "RTO"]
]);

const SHADOWFAX_NEUTRAL_STATUSES = new Set(["ALL", "ALL ORDERS"]);
const SHADOWFAX_RETURN_IN_TRANSIT_STATUSES = new Set([
  "RTO INITIATED",
  "RTO IN TRANSIT",
  "IN RTO/RTS PROCESS",
  "IN TRANSIT RETURN",
  "RETURN - IN TRANSIT",
  "RETURN INITIATED",
  "RTS",
  "TO BE RTO SOON",
  "ORDERS IN RETURN JOURNEY",
  "RETURNING TO ORIGIN"
]);
const SHADOWFAX_RETURN_COMPLETE_STATUSES = new Set([
  "RTO",
  "RTS DELIVERED",
  "RETURNED TO SELLER",
  "RETURN DELIVERED",
  "RTO DELIVERED",
  "RETURNED TO ORIGIN"
]);
const SHADOWFAX_NDR_STATUSES = new Set([
  "NDR",
  "CUSTOMER NOT CONTACTABLE",
  "CUSTOMER INITIATED DELAY",
  "CID"
]);
const SHADOWFAX_NDR_ATTEMPT_STATUSES = new Set([
  ...SHADOWFAX_NDR_STATUSES,
  "NOT ATTEMPTED",
  "DELIVERY NOT ATTEMPTED",
  "ATTEMPTED BUT NOT DELIVERED"
]);

function normalizeShadowfaxValue(value) {
  return normalizeStatus(value).replace(/\s+/g, " ");
}

function getShadowfaxStatusResolution({ status, orderStatus, subcategory, category, deliveryDate, rtoDate, cancelledDate, noOfAttempts } = {}) {
  const fields = [orderStatus, status, subcategory, category].map(normalizeShadowfaxValue);
  const informativeFields = fields.filter(value => value && !SHADOWFAX_NEUTRAL_STATUSES.has(value));
  const attemptCount = Number(noOfAttempts);
  const safeAttemptCount = Number.isInteger(attemptCount) && attemptCount > 0 ? attemptCount : 0;
  const recognized = value => SHADOWFAX_STATUS_MAP.has(value) && !SHADOWFAX_NEUTRAL_STATUSES.has(value);
  const firstMatch = predicate => informativeFields.find(predicate);

  // Keep the historical terminal-date precedence. A date can determine the
  // canonical status, but an entirely unknown raw combination remains reviewable.
  const rawCombinationMapped = informativeFields.some(recognized);
  if (clean(rtoDate)) return { finalStatus: "RTO", mapped: rawCombinationMapped };
  if (clean(deliveryDate)) return { finalStatus: "DELIVERED", mapped: rawCombinationMapped };
  if (clean(cancelledDate)) return { finalStatus: "CANCELLED", mapped: rawCombinationMapped };

  // Explicit return signals win over generic cancellation/attention labels: Shadowfax
  // commonly reports a cancelled order while the parcel is already entering RTS.
  const completedReturn = firstMatch(value => SHADOWFAX_RETURN_COMPLETE_STATUSES.has(value));
  if (completedReturn) return { finalStatus: "RTO", mapped: true };

  const inTransitReturn = firstMatch(value => SHADOWFAX_RETURN_IN_TRANSIT_STATUSES.has(value));
  if (inTransitReturn) return { finalStatus: "RTO In Transit", mapped: true };

  const cancelled = firstMatch(value => ["CANCELLED", "CANCELED"].includes(value));
  if (cancelled) return { finalStatus: "CANCELLED", mapped: true };

  const delivered = firstMatch(value => value === "DELIVERED");
  if (delivered) return { finalStatus: "DELIVERED", mapped: true };

  const hasNdrSignal = informativeFields.some(value => SHADOWFAX_NDR_ATTEMPT_STATUSES.has(value));
  if (hasNdrSignal && safeAttemptCount > 0) {
    return { finalStatus: `NDR ${safeAttemptCount}`, mapped: true };
  }

  // Customer-not-contactable/CID are actionable exceptions even if the report's
  // attempt count is missing or zero. They stay generic NDR rather than NDR 1.
  if (informativeFields.some(value => SHADOWFAX_NDR_STATUSES.has(value))) {
    return { finalStatus: "NDR", mapped: true };
  }

  for (const value of informativeFields) {
    const mappedValue = SHADOWFAX_STATUS_MAP.get(value);
    if (mappedValue && mappedValue !== "NDR") return { finalStatus: mappedValue, mapped: true };
  }

  return { finalStatus: "OTHER", mapped: false };
}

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

function getShadowfaxFinalStatus(statusContext = {}) {
  return getShadowfaxStatusResolution(statusContext).finalStatus;
}

function getUnmappedShadowfaxStatus(statusContext = {}) {
  return !getShadowfaxStatusResolution(statusContext).mapped;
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
