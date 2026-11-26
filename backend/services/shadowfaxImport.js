const crypto = require("crypto");
const { getShadowfaxFinalStatus, getUnmappedShadowfaxStatus } = require("./courierStatus");

function clean(value) {
  return value === undefined || value === null ? "" : String(value).trim();
}

function cleanOrderId(value) {
  return clean(value).replace("#", "").replace(/\s+/g, "");
}

function toNumber(value) {
  const cleaned = clean(value).replace(/,/g, "");
  if (!cleaned) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

function parseShadowfaxDate(value) {
  const raw = clean(value);
  if (!raw) return null;
  const match = raw.match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?$/);
  if (!match) return null;
  const [, day, month, year, hours = "00", minutes = "00"] = match;
  const parts = [Number(year), Number(month) - 1, Number(day), Number(hours), Number(minutes)];
  if (parts[1] < 0 || parts[1] > 11 || parts[2] < 1 || parts[2] > 31 || parts[3] > 23 || parts[4] > 59) return null;
  const localWallClock = new Date(Date.UTC(parts[0], parts[1], parts[2], parts[3], parts[4]));
  if (localWallClock.getUTCFullYear() !== parts[0] || localWallClock.getUTCMonth() !== parts[1] || localWallClock.getUTCDate() !== parts[2]) return null;
  return new Date(localWallClock.getTime() - (330 * 60 * 1000)).toISOString();
}

function mapShadowfaxShipment(row, { sourceFile = "shipment.csv", syncedAt = new Date().toISOString() } = {}) {
  const orderId = cleanOrderId(row["Client Order ID"]);
  const status = clean(row.Status);
  const orderStatus = clean(row["Order Status"]);
  const subcategory = clean(row.Subcategory);
  const noOfAttempts = toNumber(row["No of Attempts"]) ?? 0;
  const deliveryDate = parseShadowfaxDate(row["Delivery Date"]);
  const rtoDate = parseShadowfaxDate(row["RTO Date"]);
  const cancelledDate = parseShadowfaxDate(row["Cancelled Date"]);
  const category = clean(row.Catgory);
  const statusContext = { status, orderStatus, subcategory, category, deliveryDate, rtoDate, cancelledDate, noOfAttempts };
  return {
    awb: clean(row["AWB Number"]),
    client_order_id: orderId,
    client: clean(row.Client) || null,
    request_type: clean(row["Request Type"]) || null,
    customer_pincode: clean(row["Customer Pincode"]) || null,
    customer_city: clean(row["Customer City"]) || null,
    customer_contact_number: clean(row["Customer Contact Number"]) || null,
    order_date: parseShadowfaxDate(row["Order Date"]),
    last_status_updated_at: parseShadowfaxDate(row["Last Status Updated At"]),
    first_attempt_at: parseShadowfaxDate(row["First Attempt"]),
    cancelled_date: cancelledDate,
    delivery_date: deliveryDate,
    rto_date: rtoDate,
    no_of_attempts: noOfAttempts,
    category: category || null,
    subcategory: subcategory || null,
    order_status: orderStatus || null,
    payment_mode: clean(row["Payment Mode"]) || null,
    cod_amount: toNumber(row["COD Amount"]),
    status: status || null,
    picked_timestamp: parseShadowfaxDate(row["Picked Timestamp"]),
    estimated_delivery_date: parseShadowfaxDate(row["Estimated Delivery Date"]),
    current_location: clean(row["Current location"]) || null,
    rto_reason: clean(row["RTO Reason"]) || null,
    final_status: getShadowfaxFinalStatus(statusContext),
    status_is_mapped: !getUnmappedShadowfaxStatus(statusContext),
    source_file: sourceFile,
    synced_at: syncedAt
  };
}

function dedupeShadowfaxRows(rows) {
  const byAwb = new Map();
  for (const row of rows) {
    if (!row.awb || !row.client_order_id) continue;
    const prior = byAwb.get(row.awb);
    if (!prior || (row.last_status_updated_at || "") >= (prior.last_status_updated_at || "")) byAwb.set(row.awb, row);
  }
  return [...byAwb.values()];
}

function shadowfaxStatusKey(observation) {
  return crypto.createHash("sha256")
    .update([observation.raw_status, observation.raw_order_status, observation.raw_subcategory, observation.raw_category].map(value => clean(value).toUpperCase()).join("\u001f"))
    .digest("hex");
}

function buildShadowfaxStatusObservations(rows) {
  const observations = new Map();
  for (const row of rows) {
    if (row.status_is_mapped) continue;
    const observation = {
      raw_status: row.status,
      raw_order_status: row.order_status,
      raw_subcategory: row.subcategory,
      raw_category: row.category,
      observed_count: 1,
      sample_client_order_id: row.client_order_id,
      sample_awb: row.awb
    };
    observation.status_key = shadowfaxStatusKey(observation);
    const prior = observations.get(observation.status_key);
    if (prior) prior.observed_count += 1;
    else observations.set(observation.status_key, observation);
  }
  return [...observations.values()];
}

module.exports = {
  buildShadowfaxStatusObservations,
  dedupeShadowfaxRows,
  mapShadowfaxShipment,
  parseShadowfaxDate
};
